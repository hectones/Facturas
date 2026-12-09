import Link from "next/link";

export default function AuthErrorPage() {
  return (
    <div className="flex min-h-screen w-full flex-col">
      <header className="flex h-12 w-full items-center border-b border-[var(--border)] bg-[var(--header-bg)] px-4">
        <div className="flex items-center gap-2.5">
          <div className="flex size-7 items-center justify-center rounded-md bg-[var(--accent)] text-sm font-semibold">
            S
          </div>
          <span className="text-sm font-semibold">Acceso único</span>
        </div>
      </header>
      <main className="grid flex-1 place-items-center p-4 sm:p-8">
        <section className="grid w-full max-w-md gap-6 rounded-xl border border-[var(--border)] bg-[var(--surface-bg)] p-6 shadow-[0_8px_24px_rgba(0,0,0,.18)] sm:p-8">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#ffb86c]">
              Error de inicio de sesión
            </p>
            <h1 className="mt-2 text-3xl font-semibold">
              No se pudo completar el acceso
            </h1>
            <p className="mt-2 text-sm leading-6 text-[var(--text-muted)]">
              Inténtalo de nuevo. Si el problema continúa, revisa la configuración
              de inicio de sesión.
            </p>
          </div>
          <Link
            className="flex h-11 w-full items-center justify-center rounded-md bg-[var(--accent)] px-4 text-sm font-semibold text-white transition hover:bg-[var(--accent-hover)]"
            href="/"
          >
            Volver al inicio de sesión
          </Link>
        </section>
      </main>
    </div>
  );
}
