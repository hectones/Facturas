import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { isAdminEmail } from "@/lib/admin-auth";

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google],
  pages: {
    error: "/auth/error",
  },
  callbacks: {
    async signIn({ user, profile }) {
      return profile?.email_verified === true && isAdminEmail(user.email);
    },
  },
});
