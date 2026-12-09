import { Suspense } from "react";
import { connection } from "next/server";
import { auth, signIn, signOut } from "@/auth";
import { isAdminEmail } from "@/lib/admin-auth";
import WorkspaceTabs from "./WorkspaceTabs";

async function AdminContent() {
  await connection();
  const session = await auth();
  const authorized = isAdminEmail(session?.user?.email);
  const invoicePaymentDetails = authorized
    ? (process.env.INVOICE_PAYMENT_DETAILS ??
      process.env.CLIENT_INVOICE_PAYMENT_DETAILS ??
      "")
        .split(/\r?\n/)
        .map((detail) => detail.trim())
        .filter(Boolean)
    : [];

  return (
    <div className="flex min-h-screen w-full flex-col">
      <header className="flex h-12 w-full items-center justify-between border-b border-[var(--border)] bg-[var(--header-bg)] px-4 shadow-[0_1px_2px_rgba(0,0,0,.18)]">
        <div className="flex items-center gap-2.5">
          <div className="flex size-7 items-center justify-center rounded-md bg-[var(--accent)] text-sm font-semibold">
            S
          </div>
          <span className="text-sm font-semibold">Acceso único</span>
        </div>
        {authorized ? (
          <form
            action={async () => {
              "use server";
              await signOut({ redirectTo: "/" });
            }}
          >
            <button
              className="rounded-md px-3 py-1.5 text-sm text-[var(--text-muted)] transition hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
              type="submit"
            >
              Cerrar sesión
            </button>
          </form>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">Privado</span>
        )}
      </header>

      {authorized ? (
        <main className="flex w-full flex-1 flex-col gap-6 p-4 sm:p-8">
          <section className="flex w-full flex-wrap items-center justify-between gap-5 rounded-xl border border-[var(--border)] bg-[var(--surface-bg)] p-6 shadow-[0_8px_24px_rgba(0,0,0,.18)] sm:p-8">
            <div className="flex min-w-0 items-center gap-4">
              <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-xl font-semibold">
                {session?.user?.name?.charAt(0).toUpperCase() || "U"}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
                  Sesión activa
                </p>
                <h1 className="mt-1 text-2xl font-semibold">
                  {session?.user?.name || "Cuenta autorizada"}
                </h1>
                <p className="mt-1 truncate text-sm text-[var(--text-muted)]">
                  {session?.user?.email}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--window-bg)] px-4 py-3 text-sm">
              <span className="size-2 rounded-full bg-[#26a269]" />
              Acceso autorizado
            </div>
          </section>
          <WorkspaceTabs
            accountEmail={session?.user?.email ?? ""}
            accountName={session?.user?.name ?? ""}
            invoicePaymentDetails={invoicePaymentDetails}
          />
        </main>
      ) : (
        <main className="grid flex-1 place-items-center p-4 sm:p-8">
          <section className="grid w-full max-w-md gap-6 rounded-xl border border-[var(--border)] bg-[var(--surface-bg)] p-6 shadow-[0_8px_24px_rgba(0,0,0,.18)] sm:p-8">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
                Acceso privado
              </p>
              <h1 className="mt-2 text-3xl font-semibold">Iniciar sesión</h1>
              <p className="mt-2 text-sm leading-6 text-[var(--text-muted)]">
                Usa una cuenta autorizada para continuar.
              </p>
            </div>
            <form
              action={async () => {
                "use server";
                await signIn("google", { redirectTo: "/" });
              }}
            >
              <button
                className="flex h-11 w-full items-center justify-center gap-2 rounded-md bg-[var(--accent)] px-4 text-sm font-semibold text-white shadow-[0_1px_2px_rgba(0,0,0,.25)] transition hover:bg-[var(--accent-hover)] active:brightness-90"
                type="submit"
              >
                <span className="flex size-5 items-center justify-center rounded-full bg-white text-xs font-bold text-[#4285f4]">
                  G
                </span>
                Continuar con Google
              </button>
            </form>
          </section>
        </main>
      )}
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="grid min-h-screen w-full place-items-center">
          <p className="text-sm text-[var(--text-muted)]">Verificando sesión…</p>
        </div>
      }
    >
      <AdminContent />
    </Suspense>
  );
}
