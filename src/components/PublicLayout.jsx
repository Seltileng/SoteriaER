import { Outlet } from 'react-router-dom';
import Call112 from './Call112';

export default function PublicLayout() {
  return (
    <div className="public-shell">
      <Outlet />
      <Call112 />
    </div>
  );
}
