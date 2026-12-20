import {loadDictionary} from './i18n';

// The interface language is settled before any module that builds labels runs (English loads its dictionary first).
void loadDictionary().then(() => import('./boot'));
