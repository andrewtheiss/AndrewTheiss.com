import { isStaticHomePath } from './components/Splash/staticHome';

// The home entry in public/index.html has no Firebase or React dependency.
// Load the original application only for its own routes.
if (!isStaticHomePath(window.location.pathname)) {
  import('./renderTools');
}
