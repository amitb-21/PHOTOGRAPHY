/** The gallery's calls to the API. */
import { request } from '../booking/http';

export interface Photo {
  id: string;
  key: string;
  /** Folder and file name. */
  name: string;
  w: number;
  h: number;
  /** 1 when picked. */
  on: 0 | 1;
}

export interface Gallery {
  customerName: string;
  status: 'open' | 'submitted';
  selectionLimit: number | null;
  extraPrice: number;
  downloads: boolean;
  submittedAt: string | null;
  /** Paise of extra photos added to the booking. */
  charged: number;
  mediaBase: string;
  photos: Photo[];
}

export const photoUrl = (g: Gallery, p: Photo, size: 400 | 2048) => `${g.mediaBase}/${p.key}-${size}.webp`;

export const loadGallery = (id: string) => request<Gallery>('GET', `/galleries/${id}`);
export const unlockGallery = (id: string, pin: string) =>
  request<{ ok: true }>('POST', `/galleries/${id}/unlock`, { pin });
export const saveSelections = (id: string, changes: { add: string[]; remove: string[] }) =>
  request<{ selected: number }>('PUT', `/galleries/${id}/selections`, changes, { keepalive: true });
export const submitSelection = (id: string, ids: string[], cost: number) =>
  request<{ ok: true }>('POST', `/galleries/${id}/submit`, { ids, cost });
