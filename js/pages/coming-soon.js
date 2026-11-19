import { $ } from '../core/utils.js';

const pages = {
  noticias: ['Noticias municipales', 'Estamos preparando esta sección para acercarte las novedades de la Municipalidad.'],
  agenda: ['Agenda de actividades', 'Estamos preparando esta sección con las actividades culturales, deportivas y comunitarias de Laborde.'],
  guia: ['Guía de Laborde', 'Estamos preparando esta guía de instituciones, servicios y lugares de interés de la localidad.'],
  hospital: ['Hospital y áreas de salud', 'Esta área está en desarrollo. Pronto vas a encontrar acá información del Hospital Municipal y sus áreas de salud.']
};
const page = document.body.dataset.page;
const [title, description] = pages[page] || ['Esta sección', 'Estamos preparando esta sección.'];
document.title = `${title} — Municipalidad de Laborde`;
$('#coming-soon-eyebrow').textContent = title;
$('#coming-soon-description').textContent = description;
document.querySelectorAll('.mobile-menu a, .nav a').forEach(link => {
  if (new URL(link.href).pathname.endsWith(`/${page}.html`)) link.setAttribute('aria-current', 'page');
});
