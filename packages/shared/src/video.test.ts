import { describe, expect, it } from 'vitest';
import { videoEmbedUrl } from './video';

describe('videoEmbedUrl', () => {
  const yt = 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ';
  it('reads the common YouTube URL forms and uses the no-cookie host', () => {
    for (const url of [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3',
      'https://youtu.be/dQw4w9WgXcQ',
      'https://youtube.com/shorts/dQw4w9WgXcQ',
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
    ]) {
      expect(videoEmbedUrl('youtube', url), url).toBe(yt);
    }
  });
  it('reads Vimeo URLs', () => {
    expect(videoEmbedUrl('vimeo', 'https://vimeo.com/123456789')).toBe(
      'https://player.vimeo.com/video/123456789',
    );
    expect(videoEmbedUrl('vimeo', 'https://player.vimeo.com/video/123456789')).toBe(
      'https://player.vimeo.com/video/123456789',
    );
  });
  it('returns empty for anything it cannot trust', () => {
    expect(videoEmbedUrl('youtube', 'https://evil.example/watch?v=dQw4w9WgXcQ')).toBe('');
    expect(videoEmbedUrl('youtube', 'https://www.youtube.com/channel/abc')).toBe('');
    expect(videoEmbedUrl('youtube', 'https://youtu.be/"><script>')).toBe('');
    expect(videoEmbedUrl('vimeo', 'https://vimeo.com/studio')).toBe('');
    expect(videoEmbedUrl('vimeo', 'not a url')).toBe('');
  });
});
