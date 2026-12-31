import { NotFoundView } from '../components/NotFoundView';

export const metadata = { title: 'Page not found | Qlipzagram', description: 'The page you are looking for does not exist.' };

export default function NotFound() {
  return <NotFoundView />;
}
