const SEEN: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }
/** What a file is by its name, where it is a film or a picture that a page can show. */
export const seenAs = (name: string): string | undefined => SEEN[/\.([a-z0-9]{2,4})$/i.exec(name)?.[1]!.toLowerCase() ?? '']
