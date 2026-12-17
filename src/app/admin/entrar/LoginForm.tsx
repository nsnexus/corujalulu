"use client";

import { useActionState } from "react";
import { adminLogin, type LoginState } from "./actions";

export default function LoginForm() {
  const [state, action, busy] = useActionState<LoginState, FormData>(adminLogin, {});
  return (
    <form action={action} className="space-y-4">
      <p className="text-ink/60">Digite a senha de acesso ao painel.</p>
      <input
        type="password"
        name="password"
        required
        autoFocus
        autoComplete="current-password"
        className="input"
        placeholder="Senha"
      />
      <button disabled={busy} className="btn-primary w-full">{busy ? "Entrando…" : "Entrar"}</button>
      {state.error && <p className="text-sm font-semibold text-coral-400">{state.error}</p>}
    </form>
  );
}
