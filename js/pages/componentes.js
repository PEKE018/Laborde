import { toast, comingSoon, withBusy } from '../core/ui.js';

document.getElementById('demo-toast').onclick = () => toast('Copiado al portapapeles');
document.getElementById('demo-modal').onclick = () => comingSoon('Turnos para licencia de conducir');
document.querySelectorAll('[data-soon]').forEach(button => {
  button.onclick = () => comingSoon(button.dataset.soon);
});
document.getElementById('demo-busy').onclick = event => withBusy(event.currentTarget, () => new Promise(resolve => setTimeout(resolve, 1500)));
document.querySelectorAll('.chip').forEach(chip => {
  chip.onclick = () => {
    document.querySelectorAll('.chip').forEach(other => other.setAttribute('aria-pressed', other === chip));
  };
});
