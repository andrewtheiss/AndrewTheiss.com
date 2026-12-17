import { render, screen, waitFor } from '@testing-library/react';
import App from './App';
import { FirebaseContext } from '../Firebase';
import { goToStaticHome } from '../Splash/staticHome';
import React from 'react';
import { act } from 'react-dom/test-utils';

// Mock the classic splash page to avoid heavy Vanta/three setup in tests
jest.mock('../Splash/SplashPage', () => ({
  __esModule: true,
  default: () => <div>Mock Splash</div>,
}));

// "/" belongs to the static portfolio in public/index.html. The router hands
// off with a full page load, which jsdom cannot perform, so watch the helper.
jest.mock('../Splash/staticHome', () => ({
  isStaticHomePath: (pathname) => pathname === '/' || pathname === '/index.html',
  goToStaticHome: jest.fn(),
}));

const signedOutFirebase = {
  onAuthStateChanged: (callback) => {
    callback(null);
    return () => { };
  },
  isDesktopShell: () => false,
  handleRedirectResult: () => Promise.resolve(null),
};

// App creates its own BrowserRouter, so set the URL before rendering.
// Rendering inside act() and waiting a tick lets lazy routes finish loading.
const renderAt = async (path, firebase = signedOutFirebase) => {
  window.history.pushState({}, '', path);
  await act(async () => {
    render(
      <FirebaseContext.Provider value={firebase}>
        <App />
      </FirebaseContext.Provider>
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

beforeEach(() => {
  goToStaticHome.mockClear();
});

test('keeps the original landing page at /classic', async () => {
  await renderAt('/classic');
  expect(await screen.findByText(/mock splash/i)).toBeInTheDocument();
  expect(goToStaticHome).not.toHaveBeenCalled();
});

test('hands "/" over to the static homepage', async () => {
  await renderAt('/');
  await waitFor(() => expect(goToStaticHome).toHaveBeenCalled());
  expect(screen.queryByText(/mock splash/i)).not.toBeInTheDocument();
});

test('sends unknown paths to the homepage', async () => {
  await renderAt('/no-such-page');
  await waitFor(() => expect(goToStaticHome).toHaveBeenCalled());
  expect(window.location.pathname).toBe('/');
});

test('opens the Chocolate Party story for old chocolate paths', async () => {
  await renderAt('/chocolate/batches');
  await waitFor(() => expect(goToStaticHome).toHaveBeenCalledWith('#work/chocolate'));
});

test.each(['/usage', '/light-cycle', '/wedding'])(
  'asks signed-out visitors to sign in before %s',
  async (path) => {
    await renderAt(path);
    expect(await screen.findByPlaceholderText(/email address/i)).toBeInTheDocument();
    expect(window.location.pathname).toBe('/signin');
    expect(goToStaticHome).not.toHaveBeenCalled();
  }
);
