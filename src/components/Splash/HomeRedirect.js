import { useEffect } from 'react';
import { goToStaticHome } from './staticHome';

// Rendered when the router lands on "/" from inside the app: after sign-in or
// sign-up, or as the fallback for an unknown path. A full reload at the root
// lets the static portfolio entry in public/index.html take over.
export const HomeRedirect = ({ hash }) => {
  useEffect(() => {
    goToStaticHome(hash);
  }, [hash]);
  return null;
};

export default HomeRedirect;
