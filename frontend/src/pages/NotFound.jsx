import { Link } from 'react-router-dom';
import logo from '../assets/logo.jpg';
import './NotFound.css';

export default function NotFound() {
  return (
    <main className="store-not-found" aria-label="404">
      <div className="missing-code" aria-hidden="true">
        4<span><img src={logo} alt="" /></span>4
      </div>
      <h1>Page not found<span>.</span></h1>
      <p>This link may be outdated, or the address may be incorrect.</p>
      <nav aria-label="Return to Upper Store">
        <Link to="/">← Back to home</Link>
        <Link to="/products">Explore catalog →</Link>
      </nav>
    </main>
  );
}
