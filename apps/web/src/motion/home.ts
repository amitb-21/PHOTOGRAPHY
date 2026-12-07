import { initCarousel } from '../scripts/carousel';
import { runIntro } from '../scripts/intro';
import { initPrints } from '../scripts/prints';
import { initHero } from './hero';

/** Home page: shutter intro (once per visit), focus-pull hero, arc of stories, prints on a table. */
const hero = initHero();
if (document.getElementById('intro-cover')) hero.prime();
void runIntro().then(() => hero.play());
initCarousel();
initPrints();
