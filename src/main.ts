import './style.css';

const app = document.querySelector<HTMLDivElement>('#app');
if (app) {
  app.innerHTML = `
    <main class="mx-auto max-w-4xl px-6 py-12">
      <h1 class="text-2xl font-bold tracking-tight">E-Rechnung Batch Tool</h1>
      <p class="mt-2 text-sm text-slate-600">
        100% Lokal im Browser – kein Upload.
      </p>
    </main>
  `;
}
