import { NavLink } from 'react-router-dom';
import * as ROUTES from '../../constants/routes.js';
import './Navigation.css';

// Slim bar above the page shell on every tool page. The homepage itself is the
// static portfolio in public/index.html, so links to it are plain anchors that
// load a new document instead of router links.
const Navigation = () => (
  <nav className="site-bar" aria-label="Site">
    <a className="site-bar-home" href={ROUTES.LANDING}>
      <img src={`${process.env.PUBLIC_URL}/portfolio/mark.svg`} width="30" height="24" alt="" />
      <span>Andrew Theiss</span>
    </a>
    <div className="site-bar-links">
      <NavLink to={ROUTES.MEDITATION}>Meditation</NavLink>
      <NavLink to={ROUTES.EQUITY}>Equity</NavLink>
      <NavLink to={ROUTES.MUSIC}>Music</NavLink>
      <a href={`${ROUTES.LANDING}#tools`}>All tools</a>
    </div>
  </nav>
);

export default Navigation;

export function LoginButton(props) {
  return (
    <button onClick={props.onClick}>
      Login
    </button>
  );
}
export function LogoutButton(props) {
  return (
    <button onClick={props.onClick}>
      Logout
    </button>
  );
}
