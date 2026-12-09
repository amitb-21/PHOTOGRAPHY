import type { Chapter } from '@studio/shared';
import { api } from '../api';

// The portfolio shapes the admin screens share (kept here so no screen imports another for its types).
export type Photo = {
  id: string;
  width: number;
  height: number;
  alt: string;
  focalX: number;
  focalY: number;
  chapter: Chapter | null;
};
export type Category = {
  id: string;
  name: string;
  visible: boolean;
  storyCount: number;
  coverPhotoId: string | null;
};
export type StoryRow = {
  id: string;
  categoryId: string;
  title: string;
  slug: string;
  venue: string | null;
  eventDate: string | null;
  description: string | null;
  coverPhotoId: string | null;
  published: boolean;
  featured: boolean;
};
export type StoryDetail = StoryRow & { photos: Photo[] };

export const getCategories = () =>
  api<{ categories: Category[] }>('GET', '/categories').then((r) => r.categories);
