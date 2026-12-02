/** Map file types the app accepts (roadmap 1.3). Pure. */
export type MapFileKind = 'image' | 'gif' | 'video';

export const MAP_FILE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm'] as const;
export type MapFileExtension = (typeof MAP_FILE_EXTENSIONS)[number];

export function extensionOf(name: string): string {
  const m = /\.([A-Za-z0-9]+)$/.exec(name);
  return m ? m[1]!.toLowerCase() : '';
}

export function isMapFile(name: string): boolean {
  return (MAP_FILE_EXTENSIONS as readonly string[]).includes(extensionOf(name));
}

/** How the renderer loads a map asset, from its file name. */
export function mapFileKind(name: string): MapFileKind | null {
  switch (extensionOf(name)) {
    case 'png':
    case 'jpg':
    case 'jpeg':
    case 'webp':
      return 'image';
    case 'gif':
      return 'gif';
    case 'mp4':
    case 'webm':
      return 'video';
    default:
      return null;
  }
}

/** The scene model's `media` field (GIFs animate but are stored as images). */
export function mapMediaOf(name: string): 'image' | 'video' | null {
  const k = mapFileKind(name);
  return k === null ? null : k === 'video' ? 'video' : 'image';
}
