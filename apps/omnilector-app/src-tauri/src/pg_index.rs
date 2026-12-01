//! The AI book index in PostgreSQL, when the user picks it over IndexedDB.
//! Passages, their embeddings (pgvector) and a full-text column live in two
//! tables; similarity and keyword search both run in the database, and the
//! webview merges the two result lists as it does for IndexedDB.
//!
//! The webview passes the connection string with every call; one connection
//! is kept and replaced when the string changes or the connection drops.

use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tauri::State;
use tokio::sync::Mutex;
use tokio_postgres::{Client, Row};

const SCHEMA: &str = "
CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE IF NOT EXISTS omnilector_book_index (
  book_hash text PRIMARY KEY,
  book_title text NOT NULL,
  author_name text NOT NULL,
  total_sections integer NOT NULL,
  total_chunks integer NOT NULL,
  embedding_model text NOT NULL,
  last_updated bigint NOT NULL,
  granularity text
);
CREATE TABLE IF NOT EXISTS omnilector_chunks (
  seq bigserial PRIMARY KEY,
  id text NOT NULL UNIQUE,
  book_hash text NOT NULL,
  section_index integer NOT NULL,
  chapter_index integer NOT NULL,
  chapter_title text NOT NULL,
  text text NOT NULL,
  page_number integer NOT NULL,
  embedding vector,
  tsv tsvector GENERATED ALWAYS AS (to_tsvector('simple', chapter_title || ' ' || text)) STORED
);
CREATE INDEX IF NOT EXISTS omnilector_chunks_book ON omnilector_chunks (book_hash, seq);
CREATE INDEX IF NOT EXISTS omnilector_chunks_tsv ON omnilector_chunks USING gin (tsv);
";

const CHUNK_COLUMNS: &str =
    "id, book_hash, section_index, chapter_index, chapter_title, text, page_number";

#[derive(Default)]
pub struct PgIndexState(Mutex<Option<(String, Arc<Client>)>>);

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookIndexMeta {
    book_hash: String,
    book_title: String,
    author_name: String,
    total_sections: i32,
    total_chunks: i32,
    embedding_model: String,
    last_updated: i64,
    granularity: Option<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Chunk {
    id: String,
    book_hash: String,
    section_index: i32,
    chapter_index: i32,
    chapter_title: String,
    text: String,
    page_number: i32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    embedding: Option<Vec<f32>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScoredChunk {
    #[serde(flatten)]
    chunk: Chunk,
    score: f64,
    search_method: &'static str,
}

#[derive(Serialize)]
pub struct SearchResults {
    vector: Vec<ScoredChunk>,
    keyword: Vec<ScoredChunk>,
}

fn db_error(e: tokio_postgres::Error) -> String {
    match e.as_db_error() {
        Some(db) => db.message().to_string(),
        None => e.to_string(),
    }
}

/// pgvector's text form, bound as `$n::text::vector`.
fn vector_literal(embedding: &[f32]) -> String {
    let values: Vec<String> = embedding.iter().map(f32::to_string).collect();
    format!("[{}]", values.join(","))
}

/// A tsquery matching any word of the question, like the IndexedDB keyword
/// search. Only letters and digits reach it, so no tsquery syntax can.
fn keyword_query(query: &str) -> Option<String> {
    let mut words: Vec<String> = Vec::new();
    for word in query.split(|c: char| !c.is_alphanumeric()) {
        let word = word.to_lowercase();
        if !word.is_empty() && !words.contains(&word) {
            words.push(word);
        }
    }
    (!words.is_empty()).then(|| words.join(" | "))
}

fn tls() -> Result<tokio_postgres_rustls::MakeRustlsConnect, String> {
    let mut roots = rustls::RootCertStore::empty();
    roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    for cert in rustls_native_certs::load_native_certs().certs {
        let _ = roots.add(cert);
    }
    let config = rustls::ClientConfig::builder_with_provider(Arc::new(
        rustls::crypto::ring::default_provider(),
    ))
    .with_safe_default_protocol_versions()
    .map_err(|e| e.to_string())?
    .with_root_certificates(roots)
    .with_no_client_auth();
    Ok(tokio_postgres_rustls::MakeRustlsConnect::new(config))
}

/// Opens a connection and creates the tables if they are missing.
async fn connect(url: &str) -> Result<Client, String> {
    if url.trim().is_empty() {
        return Err("No PostgreSQL connection string is set".into());
    }
    let (client, connection) = tokio_postgres::connect(url, tls()?)
        .await
        .map_err(db_error)?;
    tauri::async_runtime::spawn(async move {
        if let Err(e) = connection.await {
            log::warn!("PostgreSQL index connection closed: {e}");
        }
    });
    client.batch_execute(SCHEMA).await.map_err(db_error)?;
    Ok(client)
}

async fn client(state: &PgIndexState, url: &str) -> Result<Arc<Client>, String> {
    let mut current = state.0.lock().await;
    if let Some((current_url, client)) = current.as_ref() {
        if current_url == url && !client.is_closed() {
            return Ok(client.clone());
        }
    }
    let client = Arc::new(connect(url).await?);
    *current = Some((url.to_string(), client.clone()));
    Ok(client)
}

fn chunk_from(row: &Row) -> Chunk {
    Chunk {
        id: row.get("id"),
        book_hash: row.get("book_hash"),
        section_index: row.get("section_index"),
        chapter_index: row.get("chapter_index"),
        chapter_title: row.get("chapter_title"),
        text: row.get("text"),
        page_number: row.get("page_number"),
        embedding: None,
    }
}

fn scored(rows: Vec<Row>, search_method: &'static str) -> Vec<ScoredChunk> {
    rows.iter()
        .map(|row| ScoredChunk {
            chunk: chunk_from(row),
            score: row.get("score"),
            search_method,
        })
        .collect()
}

async fn server_versions(client: &Client) -> Result<String, tokio_postgres::Error> {
    let row = client
        .query_one(
            "SELECT current_setting('server_version'), \
             (SELECT extversion FROM pg_extension WHERE extname = 'vector')",
            &[],
        )
        .await?;
    let server: String = row.get(0);
    let vector: String = row.get(1);
    Ok(format!("PostgreSQL {server}, pgvector {vector}"))
}

async fn get_meta(
    client: &Client,
    book_hash: &str,
) -> Result<Option<BookIndexMeta>, tokio_postgres::Error> {
    let row = client
        .query_opt(
            "SELECT * FROM omnilector_book_index WHERE book_hash = $1",
            &[&book_hash],
        )
        .await?;
    Ok(row.map(|row| BookIndexMeta {
        book_hash: row.get("book_hash"),
        book_title: row.get("book_title"),
        author_name: row.get("author_name"),
        total_sections: row.get("total_sections"),
        total_chunks: row.get("total_chunks"),
        embedding_model: row.get("embedding_model"),
        last_updated: row.get("last_updated"),
        granularity: row.get("granularity"),
    }))
}

async fn save_meta(client: &Client, meta: &BookIndexMeta) -> Result<(), tokio_postgres::Error> {
    client
        .execute(
            "INSERT INTO omnilector_book_index VALUES ($1, $2, $3, $4, $5, $6, $7, $8) \
             ON CONFLICT (book_hash) DO UPDATE SET book_title = $2, author_name = $3, \
             total_sections = $4, total_chunks = $5, embedding_model = $6, \
             last_updated = $7, granularity = $8",
            &[
                &meta.book_hash,
                &meta.book_title,
                &meta.author_name,
                &meta.total_sections,
                &meta.total_chunks,
                &meta.embedding_model,
                &meta.last_updated,
                &meta.granularity,
            ],
        )
        .await?;
    Ok(())
}

async fn save_chunks(client: &Client, chunks: &[Chunk]) -> Result<(), tokio_postgres::Error> {
    let statement = client
        .prepare(&format!(
            "INSERT INTO omnilector_chunks ({CHUNK_COLUMNS}, embedding) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8::text::vector)"
        ))
        .await?;
    let embeddings: Vec<Option<String>> = chunks
        .iter()
        .map(|c| c.embedding.as_deref().map(vector_literal))
        .collect();
    // the inserts are pipelined over the one connection, in reading order
    let statement = &statement;
    let inserts = chunks
        .iter()
        .zip(&embeddings)
        .map(|(c, embedding)| async move {
            client
                .execute(
                    statement,
                    &[
                        &c.id,
                        &c.book_hash,
                        &c.section_index,
                        &c.chapter_index,
                        &c.chapter_title,
                        &c.text,
                        &c.page_number,
                        embedding,
                    ],
                )
                .await
        });
    futures::future::try_join_all(inserts).await?;
    Ok(())
}

async fn book_chunks(
    client: &Client,
    book_hash: &str,
) -> Result<Vec<Chunk>, tokio_postgres::Error> {
    let rows = client
        .query(
            &format!(
                "SELECT {CHUNK_COLUMNS} FROM omnilector_chunks WHERE book_hash = $1 ORDER BY seq"
            ),
            &[&book_hash],
        )
        .await?;
    Ok(rows.iter().map(chunk_from).collect())
}

async fn clear_book(client: &Client, book_hash: &str) -> Result<(), tokio_postgres::Error> {
    // one statement, so the book's meta and passages go together
    client
        .execute(
            "WITH meta AS (DELETE FROM omnilector_book_index WHERE book_hash = $1) \
             DELETE FROM omnilector_chunks WHERE book_hash = $1",
            &[&book_hash],
        )
        .await?;
    Ok(())
}

/// The `limit` passages nearest the question's embedding (when given) and the
/// `limit` best keyword matches, none past `max_page`.
async fn search(
    client: &Client,
    book_hash: &str,
    embedding: Option<&[f32]>,
    query: &str,
    limit: i64,
    max_page: Option<i32>,
) -> Result<SearchResults, tokio_postgres::Error> {
    let vector = match embedding {
        Some(embedding) => {
            let literal = vector_literal(embedding);
            let rows = client
                .query(
                    &format!(
                        "SELECT {CHUNK_COLUMNS}, 1 - (embedding <=> $2::text::vector) AS score \
                         FROM omnilector_chunks \
                         WHERE book_hash = $1 AND embedding IS NOT NULL \
                         AND vector_dims(embedding) = vector_dims($2::text::vector) \
                         AND ($4::int4 IS NULL OR page_number <= $4) \
                         ORDER BY embedding <=> $2::text::vector LIMIT $3"
                    ),
                    &[&book_hash, &literal, &limit, &max_page],
                )
                .await?;
            scored(rows, "vector")
        }
        None => Vec::new(),
    };
    let keyword = match keyword_query(query) {
        Some(tsquery) => {
            let rows = client
                .query(
                    &format!(
                        "SELECT {CHUNK_COLUMNS}, ts_rank(tsv, q)::float8 AS score \
                         FROM omnilector_chunks, to_tsquery('simple', $2) q \
                         WHERE book_hash = $1 AND tsv @@ q \
                         AND ($4::int4 IS NULL OR page_number <= $4) \
                         ORDER BY score DESC LIMIT $3"
                    ),
                    &[&book_hash, &tsquery, &limit, &max_page],
                )
                .await?;
            scored(rows, "bm25")
        }
        None => Vec::new(),
    };
    Ok(SearchResults { vector, keyword })
}

/// Connects (creating the tables if needed) and names the server and pgvector versions.
#[tauri::command]
pub async fn pg_index_test(state: State<'_, PgIndexState>, url: String) -> Result<String, String> {
    server_versions(&*client(&state, &url).await?)
        .await
        .map_err(db_error)
}

#[tauri::command]
pub async fn pg_index_get_meta(
    state: State<'_, PgIndexState>,
    url: String,
    book_hash: String,
) -> Result<Option<BookIndexMeta>, String> {
    get_meta(&*client(&state, &url).await?, &book_hash)
        .await
        .map_err(db_error)
}

#[tauri::command]
pub async fn pg_index_save_meta(
    state: State<'_, PgIndexState>,
    url: String,
    meta: BookIndexMeta,
) -> Result<(), String> {
    save_meta(&*client(&state, &url).await?, &meta)
        .await
        .map_err(db_error)
}

#[tauri::command]
pub async fn pg_index_save_chunks(
    state: State<'_, PgIndexState>,
    url: String,
    chunks: Vec<Chunk>,
) -> Result<(), String> {
    save_chunks(&*client(&state, &url).await?, &chunks)
        .await
        .map_err(db_error)
}

/// Every passage of the book, in reading order, without embeddings.
#[tauri::command]
pub async fn pg_index_chunks(
    state: State<'_, PgIndexState>,
    url: String,
    book_hash: String,
) -> Result<Vec<Chunk>, String> {
    book_chunks(&*client(&state, &url).await?, &book_hash)
        .await
        .map_err(db_error)
}

#[tauri::command]
pub async fn pg_index_clear_book(
    state: State<'_, PgIndexState>,
    url: String,
    book_hash: String,
) -> Result<(), String> {
    clear_book(&*client(&state, &url).await?, &book_hash)
        .await
        .map_err(db_error)
}

#[tauri::command]
pub async fn pg_index_search(
    state: State<'_, PgIndexState>,
    url: String,
    book_hash: String,
    embedding: Option<Vec<f32>>,
    query: String,
    limit: i64,
    max_page: Option<i32>,
) -> Result<SearchResults, String> {
    let client = client(&state, &url).await?;
    search(
        &client,
        &book_hash,
        embedding.as_deref(),
        &query,
        limit,
        max_page,
    )
    .await
    .map_err(db_error)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keyword_query_matches_any_word_once() {
        assert_eq!(
            keyword_query("Who is Gatsby? who!").as_deref(),
            Some("who | is | gatsby")
        );
    }

    #[test]
    fn keyword_query_drops_tsquery_syntax() {
        assert_eq!(
            keyword_query("a & (b | !c):*").as_deref(),
            Some("a | b | c")
        );
        assert_eq!(keyword_query("?! -- "), None);
    }

    #[test]
    fn keyword_query_keeps_non_latin_words() {
        assert_eq!(
            keyword_query("¿Quién es Señor Ñandú?").as_deref(),
            Some("quién | es | señor | ñandú")
        );
    }

    #[test]
    fn vector_literal_is_pgvector_text() {
        assert_eq!(vector_literal(&[0.5, -1.0, 2.25]), "[0.5,-1,2.25]");
    }

    fn chunk(id: &str, section_index: i32, text: &str, embedding: Vec<f32>) -> Chunk {
        Chunk {
            id: id.into(),
            book_hash: "pg-test-book".into(),
            section_index,
            chapter_index: 0,
            chapter_title: "One".into(),
            text: text.into(),
            page_number: section_index,
            embedding: Some(embedding),
        }
    }

    /// Against a real server with pgvector:
    /// `PG_INDEX_TEST_URL=postgres://... cargo test -p Omnilector --lib pg_index -- --ignored`
    #[test]
    #[ignore]
    fn round_trip_against_a_real_database() {
        let Ok(url) = std::env::var("PG_INDEX_TEST_URL") else {
            return;
        };
        tauri::async_runtime::block_on(async {
            let client = connect(&url).await.unwrap();
            assert!(server_versions(&client).await.unwrap().contains("pgvector"));
            let book = "pg-test-book";
            clear_book(&client, book).await.unwrap();
            assert!(get_meta(&client, book).await.unwrap().is_none());

            save_chunks(
                &client,
                &[
                    chunk("pg-test-book-0", 0, "Gatsby throws a party", vec![1.0, 0.0]),
                    chunk("pg-test-book-1", 1, "Nick rents a house", vec![0.0, 1.0]),
                    chunk(
                        "pg-test-book-2",
                        5,
                        "Gatsby looks at the green light",
                        vec![0.9, 0.1],
                    ),
                ],
            )
            .await
            .unwrap();
            let meta = BookIndexMeta {
                book_hash: book.into(),
                book_title: "Gatsby".into(),
                author_name: "Fitzgerald".into(),
                total_sections: 6,
                total_chunks: 3,
                embedding_model: "m".into(),
                last_updated: 1_764_000_000_000,
                granularity: Some("book".into()),
            };
            save_meta(&client, &meta).await.unwrap();
            save_meta(&client, &meta).await.unwrap(); // re-saving replaces
            let stored = get_meta(&client, book).await.unwrap().unwrap();
            assert_eq!(stored.total_chunks, 3);
            assert_eq!(stored.granularity.as_deref(), Some("book"));

            let ids: Vec<String> = book_chunks(&client, book)
                .await
                .unwrap()
                .into_iter()
                .map(|c| c.id)
                .collect();
            assert_eq!(ids, ["pg-test-book-0", "pg-test-book-1", "pg-test-book-2"]);

            let found = search(&client, book, Some(&[1.0, 0.0]), "Gatsby light?", 10, None)
                .await
                .unwrap();
            assert_eq!(found.vector[0].chunk.id, "pg-test-book-0");
            assert!((found.vector[0].score - 1.0).abs() < 1e-6);
            // both passages naming Gatsby; the one with both words ranks first
            let keyword: Vec<&str> = found.keyword.iter().map(|r| r.chunk.id.as_str()).collect();
            assert_eq!(keyword, ["pg-test-book-2", "pg-test-book-0"]);

            // spoiler bound: nothing past page 1
            let bounded = search(&client, book, Some(&[1.0, 0.0]), "Gatsby", 10, Some(1))
                .await
                .unwrap();
            assert!(bounded.vector.iter().all(|r| r.chunk.page_number <= 1));
            assert_eq!(bounded.keyword.len(), 1);

            // a question embedded by another model (other dimensions) finds no vectors
            let other = search(&client, book, Some(&[1.0, 0.0, 0.0]), "", 10, None)
                .await
                .unwrap();
            assert!(other.vector.is_empty() && other.keyword.is_empty());

            clear_book(&client, book).await.unwrap();
            assert!(get_meta(&client, book).await.unwrap().is_none());
            assert!(book_chunks(&client, book).await.unwrap().is_empty());
        });
    }
}
