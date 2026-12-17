// The homepage at "/" is the static portfolio in public/index.html. It does not
// load React or Firebase (see src/index.js), so the router cannot render it.

export const isStaticHomePath = (pathname) => pathname === '/' || pathname === '/index.html';

// Hand the document over to the static homepage. `hash` can deep-link into it,
// e.g. '#work/chocolate' opens the Chocolate Party story.
export const goToStaticHome = (hash) => {
  const target = hash || window.location.hash || '';
  window.location.replace('/' + window.location.search + target);
};
