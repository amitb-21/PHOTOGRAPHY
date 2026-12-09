// The site's motion: the standard effects from @studio/motion plus the studio's own (effects.ts), in one registry.
// Pages name an effect in markup with data-effect="name"; page scripts call `motion.bind()`.
import { createBrowserMotion, standardEffects } from '@studio/motion';
import { appEffects } from './effects';

export const motion = createBrowserMotion([
  ...standardEffects,
  ...(appEffects as unknown as typeof standardEffects),
]);
