"use server";

import { redirect } from "next/navigation";
import { checkAdminPassword, clearAdminSession, createAdminSession } from "@/lib/admin-auth";

export type LoginState = { error?: string };

export async function adminLogin(_prev: LoginState, fd: FormData): Promise<LoginState> {
  const password = String(fd.get("password") ?? "");
  if (!process.env.ADMIN_PASSWORD) {
    return { error: "A senha do painel ainda não foi configurada no servidor." };
  }
  if (!(await checkAdminPassword(password))) {
    await new Promise((r) => setTimeout(r, 1000)); // freia tentativas em série
    return { error: "Senha incorreta." };
  }
  await createAdminSession();
  redirect("/admin");
}

export async function adminLogout() {
  await clearAdminSession();
  redirect("/admin/entrar");
}
