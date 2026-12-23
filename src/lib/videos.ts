/** Відео сайту з content/videos.json (перевіряється схемою на збірці). */
import raw from '../../content/videos.json';
import { videosSchema, type Video } from './videos-schema';

export type { Video };

const videos: Video[] = videosSchema.parse(raw);

export const getVideos = (): Video[] => videos;

/** Кидає помилку на збірці, якщо такого id немає в маніфесті. */
export function getVideo(id: string): Video {
  const v = videos.find((x) => x.id === id);
  if (!v) throw new Error(`content/videos.json: немає відео «${id}»`);
  return v;
}

export const byKind = (kind: Video['kind']): Video[] => videos.filter((v) => v.kind === kind);
