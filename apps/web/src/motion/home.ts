import { reducedMotion } from '@studio/motion';
import { initCursor } from '../scripts/cursor';
import '../lib/embed';
import { motion } from './index';

/**
 * Home page: the shutter intro, then every effect the page names with data-effect. The photo and the
 * headline wait for the intro to finish (effects with a `play` step). All motion is off under reduced motion.
 */
const ready = reducedMotion ? undefined : import('../scripts/intro').then(({ runIntro }) => runIntro());
motion.bind({ ready });
initCursor();
