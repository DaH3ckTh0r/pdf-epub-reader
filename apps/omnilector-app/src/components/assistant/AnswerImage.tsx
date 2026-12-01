'use client';

import { type ComponentProps, useState } from 'react';
import { defaultUrlTransform } from 'react-markdown';
import { LuImageOff } from 'react-icons/lu';

// react-markdown drops data: URLs. Inline images (the ones image models
// return) are kept; every other URL still goes through the default filter.
export const answerUrlTransform = (url: string) =>
  /^data:image\/(png|jpe?g|gif|webp|avif);base64,/i.test(url) ? url : defaultUrlTransform(url);

// An image in an AI answer: fits the panel, and falls back to its alt text
// when it doesn't load (a dead or made-up link).
export const AnswerImage = ({
  src,
  alt,
  className: _,
  node: __,
  ...props
}: ComponentProps<'img'> & { node?: unknown }) => {
  const [failed, setFailed] = useState(false);
  if (failed || !src) {
    return (
      <span className='text-base-content/60 inline-flex items-center gap-1 text-sm italic'>
        <LuImageOff className='size-4' aria-hidden />
        {alt}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      {...props}
      src={src}
      alt={alt}
      loading='lazy'
      onError={() => setFailed(true)}
      className='eink-bordered my-2 h-auto max-h-96 max-w-full rounded-md object-contain'
    />
  );
};
