import { initCursor } from '../scripts/cursor';
import '../lib/embed';
import { initLightbox } from './lightbox';
import { motion } from './index';

/** Story page: the viewer (works under reduced motion too), then the effects. */
initLightbox();
initCursor();
motion.bind();
