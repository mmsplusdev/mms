import { countWords } from './text.ts';

export interface ImportedDoc {
  fileName: string;
  /** The document's first heading, if it opens with one. */
  title: string;
  /** The opening paragraphs, for the free preview. */
  preview: string;
  /** The rest of the story. */
  body: string;
  words: number;
  /** Pictures are not carried over: they go in as the cover or a photo story. */
  droppedImages: boolean;
}

export const MAX_DOCX_BYTES = 15 * 1024 * 1024;

/**
 * Reads a Word (.docx) manuscript in the browser and turns it into the editor's text: headings, bold, italics,
 * lists, quotes and links survive. The converters load only when a writer uploads a file.
 */
export async function convertDocx(file: File): Promise<ImportedDoc> {
  const [mammothModule, turndownModule] = await Promise.all([import('mammoth'), import('turndown')]);
  const mammoth = (mammothModule as unknown as { default?: typeof mammothModule }).default ?? mammothModule;
  const TurndownService = turndownModule.default;

  const result = await mammoth.convertToHtml(
    { arrayBuffer: await file.arrayBuffer() },
    // Skip the image bytes; a marker is enough to know there were pictures.
    { convertImage: mammoth.images.imgElement(async () => ({ src: '' })) }
  );
  const droppedImages = /<img/i.test(result.value);
  const html = result.value.replace(/<img[^>]*>/gi, '');

  const td = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', emDelimiter: '*', strongDelimiter: '**' });
  // Word's empty anchors (bookmarks) would otherwise show up as stray links.
  td.addRule('bookmarks', { filter: (node) => node.nodeName === 'A' && !node.getAttribute('href'), replacement: (content) => content });
  const markdown = td
    .turndown(html)
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  let blocks = markdown.split(/\n{2,}/).filter((b) => b.trim());
  let title = '';
  const first = blocks[0]?.match(/^#{1,2}\s+(.+)$/);
  if (first) {
    title = first[1].replace(/[*_\\]/g, '').trim().slice(0, 200);
    blocks = blocks.slice(1);
  }

  // The free preview: the opening paragraphs, about 40 words or two paragraphs, whichever comes first.
  const previewBlocks: string[] = [];
  let i = 0;
  while (i < blocks.length - 1 && previewBlocks.length < 2 && countWords(previewBlocks.join(' ')) < 40) {
    if (!/^#/.test(blocks[i])) previewBlocks.push(blocks[i]);
    i++;
  }
  let preview = previewBlocks.join('\n\n');
  let body = blocks.slice(i).join('\n\n');
  if (!preview) {
    // A single-paragraph document: preview its opening, keep all of it as the story.
    preview = body.split(/\s+/).slice(0, 50).join(' ');
    body = blocks.join('\n\n');
  }
  return { fileName: file.name, title, preview: preview.slice(0, 5000), body, words: countWords(markdown), droppedImages };
}
