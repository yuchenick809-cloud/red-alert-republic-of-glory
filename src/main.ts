import './styles.css';
import { RedAlertApp } from './client/App';

const appRoot = document.getElementById('app');
if (appRoot) {
  new RedAlertApp(appRoot);
}
