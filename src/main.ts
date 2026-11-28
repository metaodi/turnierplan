import './style.css';
import { renderAdminPage } from './pages/AdminPage';
import { renderOverviewPage } from './pages/OverviewPage';

const root = document.getElementById('app')!;
const params = new URLSearchParams(window.location.search);

if (params.has('admin')) {
  void renderAdminPage(root);
} else {
  void renderOverviewPage(root);
}
