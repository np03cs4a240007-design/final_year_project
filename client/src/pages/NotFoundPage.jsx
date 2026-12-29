import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <section className="max-w-xl">
      <h1 className="text-xl font-semibold">Page not found</h1>
      <p className="mt-2 text-sage">The address you opened does not match any page in EquipShare.</p>
      <Link to="/" className="mt-4 inline-block text-sm font-medium text-forest underline underline-offset-4">
        Go to the home page
      </Link>
    </section>
  );
}
