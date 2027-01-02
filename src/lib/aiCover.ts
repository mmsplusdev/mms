/**
 * Covers made with "Create with AI" are saved under a name ordinary uploads never produce
 * (the upload button turns underscores into dashes), so any page can label them as made with AI.
 */
export const AI_COVER_MARK = '/ai-cover_';

export const isAiCover = (url: string | null | undefined): boolean => Boolean(url && url.includes(AI_COVER_MARK));

/** Each writer's AI pictures a day, and everyone's together, so a busy day cannot run up the bill. */
export const COVER_IMAGES_PER_DAY = 5;
export const SITE_COVER_IMAGES_PER_DAY = 150;
