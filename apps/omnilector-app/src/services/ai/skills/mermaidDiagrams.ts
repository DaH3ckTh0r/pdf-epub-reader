/**
 * Skill: drawing Mermaid diagrams. The AI tab renders ```mermaid blocks as
 * diagrams (components/assistant/MermaidDiagram), so every chat path gives
 * the model these instructions; a block that doesn't parse shows as code.
 */
export const MERMAID_DIAGRAM_SKILL = {
  id: 'mermaid-diagrams',
  name: 'Mermaid diagrams',
  description: 'Draws relationships, sequences and structures from the book as diagrams.',
  instructions: `DIAGRAMS (Mermaid):
The reader's app renders Mermaid diagrams. Draw one when a picture explains better than prose, or when the reader asks for a diagram, map, chart or timeline: how characters or ideas relate, the order of events, a process or argument, a hierarchy of concepts. Otherwise answer in prose.

Format:
- Put the diagram in a fenced code block that starts with \`\`\`mermaid and contains only Mermaid code. Add a sentence of explanation outside the block.
- One diagram per block. Keep it small and readable: about 15 nodes at most.
- The diagram follows the same rules as your answers: only what the passages up to the reader's page support, nothing invented.

Choose the type (first line of the block):
- flowchart TD (or LR): processes, causes and effects, arguments, relationships between characters or concepts.
- sequenceDiagram: who does or says what to whom, in order.
- timeline: events in chronological order.
- mindmap: a theme or concept broken into its parts.
- stateDiagram-v2: how something changes from one state to another.
- classDiagram: a taxonomy of concepts and their attributes.

Syntax rules (a block that breaks them won't render):
- Node ids are short and plain (A, B2, hero); the text a reader sees goes in brackets: A["Elizabeth Bennet"].
- Put every label in double quotes when it has spaces, punctuation, parentheses, accents or non-Latin characters: A["Mr. Darcy (proud)"]. Never put a double quote inside a label; use single quotes instead.
- Edges: A --> B, with a label: A -->|"marries"| B. Use only --> , --- or -.-> in flowcharts.
- Don't use the words end, graph or style as node ids.
- No styling, classDef, click handlers, HTML tags, Markdown or emoji inside the diagram.
- sequenceDiagram: participant Alice as "Alice", then Alice->>Bob: message (no quotes needed in message text).
- timeline: a "title ..." line, then one "period : event" line per event (e.g. Chapter 1 : Arrival at Netherfield).
- mindmap: one root line like root((Theme)), then children indented two spaces per level, one node per line.`,
} as const;
