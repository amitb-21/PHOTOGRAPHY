import { initCursor } from '../scripts/cursor';
import '../lib/embed';
import { initLightbox } from './lightbox';
import { storyEffects } from './v2';

/** Story page: the viewer (works under reduced motion too), then the effects. */
initLightbox();
initCursor();
void storyEffects();
