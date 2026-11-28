import { Link } from 'react-router-dom';
import { Button, EmptyState } from '../components/ui/index.js';

export function NotFoundPage() {
  return (
    <EmptyState
      title="Page not found"
      action={
        <Link to="/">
          <Button variant="primary" size="sm">
            Back to Home
          </Button>
        </Link>
      }
    />
  );
}
