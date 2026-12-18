import { createRoot } from 'react-dom/client';
import { UiGallery } from './gallery/UiGallery';

const root = document.getElementById('root');
const gallery = new URLSearchParams(window.location.search).has('gallery');
if (root) createRoot(root).render(gallery ? <UiGallery /> : <h1>LUPRODO — stage 0</h1>);
