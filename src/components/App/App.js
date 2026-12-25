import React, { Suspense, lazy, useContext } from 'react';
import Navigation from '../Navigation/Navigation.js';
import './App.css';
import { FirebaseContext } from '../Firebase';
import { BrowserRouter as Router, Routes, Route, Outlet, Navigate, useLocation } from 'react-router-dom';
import * as ROUTES from '../../constants/routes.js';
import { withAuthentication, AuthUserContext } from '../Session';

// Import different pages to view based on routing
import SignInPage from '../Session/SignInPage.js';
import SignUpPage from '../Session/SignUpForm.js';
import DesktopAuthPage from '../Session/DesktopAuthPage.js';

// Remaining pages
import MeditationPage from '../Meditation/MainPage.js';
import UsagePage from '../Usage/UsagePage.js';
import HomeRedirect from '../Splash/HomeRedirect.js';
import LightCyclePage from '../LightCycle/LightCyclePage.js';
import EquityPage from '../Equity/EquityPage.js';
import WeddingPage from '../Wedding/WeddingPage.js';

const MusicPage = lazy(() => import('../Music/MusicPage.js'));
const CreditsPage = lazy(() => import('../Credits/CreditsPage.js'));
// The original landing page (Vanta + three.js) now lives at /classic.
const SplashPage = lazy(() => import('../Splash/SplashPage.js'));

const ShellLayout = () => (
    <div className="app-container">
        <Navigation />
        <div className="page-shell">
            <Outlet />
        </div>
    </div>
);

const SignInWithFirebase = () => {
    const firebase = useContext(FirebaseContext);
    return <SignInPage firebase={firebase} />;
};

const RequireAuth = ({ children }) => {
    const authUser = useContext(AuthUserContext);
    const location = useLocation();
    if (authUser?.loading) return null;
    if (!authUser?.auth) {
        // Remember the page that was asked for so sign-in can return to it.
        const from = `${location.pathname}${location.search}`;
        return <Navigate to={ROUTES.SIGNIN} replace state={{ from }} />;
    }
    return children;
};

const RedirectIfAuthed = ({ children }) => {
    const authUser = useContext(AuthUserContext);
    const location = useLocation();
    if (authUser?.loading) return null;
    if (authUser?.auth) {
        return <Navigate to={location.state?.from || ROUTES.MEDITATION} replace />;
    }
    return children;
};

const RouteLoader = ({ label }) => (
    <div className="route-loader" role="status" aria-live="polite">
        <p>{label}</p>
    </div>
);

const App = () => (
    <Router>
        <Routes>
            <Route path={ROUTES.DESKTOP_AUTH} element={<DesktopAuthPage />} />
            <Route element={<ShellLayout />}>
                {/* "/" is the static portfolio in public/index.html; see HomeRedirect. */}
                <Route path={ROUTES.LANDING} element={<HomeRedirect />} />
                <Route
                    path={ROUTES.CLASSIC}
                    element={(
                        <Suspense fallback={<RouteLoader label="Loading..." />}>
                            <SplashPage />
                        </Suspense>
                    )}
                />
                <Route path={`${ROUTES.CHOCOLATE}/*`} element={<HomeRedirect hash="#work/chocolate" />} />
                <Route path={ROUTES.SIGNUP} element={<RedirectIfAuthed><SignUpPage /></RedirectIfAuthed>} />
                <Route path={ROUTES.SIGNIN} element={<RedirectIfAuthed><SignInWithFirebase /></RedirectIfAuthed>} />
                <Route path={ROUTES.USAGE} element={<RequireAuth><UsagePage /></RequireAuth>} />
                <Route path={ROUTES.MEDITATION} element={<MeditationPage />} />
                <Route
                    path={ROUTES.MUSIC}
                    element={(
                        <Suspense fallback={<RouteLoader label="Loading music studio..." />}>
                            <MusicPage />
                        </Suspense>
                    )}
                />
                <Route path={ROUTES.LIGHTCYCLE} element={<RequireAuth><LightCyclePage /></RequireAuth>} />
                <Route path={ROUTES.EQUITY} element={<EquityPage />} />
                <Route path={ROUTES.WEDDING} element={<RequireAuth><WeddingPage /></RequireAuth>} />
                {/* Not wrapped in RequireAuth: the page has its own signed-out and unauthorized states. */}
                <Route
                    path={ROUTES.CREDITS}
                    element={(
                        <Suspense fallback={<RouteLoader label="Loading AI credits..." />}>
                            <CreditsPage />
                        </Suspense>
                    )}
                />
                <Route path="*" element={<Navigate to={ROUTES.LANDING} replace />} />
            </Route>
        </Routes>
    </Router>
);
export default withAuthentication(App);
/*
https://reactrouter.com/web/example/nesting
https://reactrouter.com/web/example/auth-workflow
  */
