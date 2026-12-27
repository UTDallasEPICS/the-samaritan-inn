import { PrismaAdapter } from "@auth/prisma-adapter";
import type { NextAuthOptions } from "next-auth";
import type { Adapter } from "next-auth/adapters";
import { getServerSession } from "next-auth/next";
import { getToken } from "next-auth/jwt";
import { cookies } from "next/headers";
import CredentialsProvider from "next-auth/providers/credentials";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { can, isRole } from "@/lib/permissions";
import type { Permission, Role } from "@/lib/permissions";

if (!process.env.NEXTAUTH_URL) {
  console.warn("Warning: NEXTAUTH_URL not set");
}

if (!process.env.NEXTAUTH_SECRET) {
  console.warn("Warning: NEXTAUTH_SECRET not set - JWT tokens may not be secure");
}

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma) as Adapter,
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          return null;
        }

        const user = await prisma.user.findUnique({
          where: { email: credentials.email },
        });

        if (!user) {
          return null;
        }

        const isPasswordValid = await bcrypt.compare(
          credentials.password,
          user.password
        );

        if (!isPasswordValid) {
          return null;
        }

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          role: isRole(user.role) ? user.role : "resident",
        };
      },
    }),
  ],
  session: {
    strategy: "jwt",
  },
  callbacks: {
    async jwt({ token, user, trigger }) {
      if (user) {
        token.id = user.id;
        token.role = user.role;
      }
      // Client called useSession().update() (e.g. after editing their name):
      // re-read the name from the database instead of trusting the client payload.
      if (trigger === "update" && token.id) {
        const fresh = await prisma.user.findUnique({
          where: { id: token.id },
          select: { name: true },
        });
        if (fresh) {
          token.name = fresh.name;
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as Role;
      }
      return session;
    },
  },
  pages: {
    signIn: "/auth/login",
  },
};

export async function getSession() {
  return await getServerSession(authOptions);
}

async function getUserByEmail(email: string) {
  return prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, name: true, role: true },
  });
}

export async function getCurrentUser() {
  // Primary: cookies() + getToken — works in App Router route handlers
  try {
    const cookieStore = await cookies();
    const cookieHeader = cookieStore.getAll().map(c => `${c.name}=${c.value}`).join("; ");
    const fakeReq = new Request("http://localhost", { headers: { cookie: cookieHeader } });
    const token = await getToken({ req: fakeReq as any, secret: process.env.NEXTAUTH_SECRET });
    if (token?.email) {
      return getUserByEmail(token.email as string);
    }
  } catch {
    // fall through
  }

  // Fallback: getServerSession — works in Server Components
  const session = await getSession();
  if (!session?.user?.email) return null;
  return getUserByEmail(session.user.email);
}

export async function requireAuth() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/auth/login");
  }

  return user;
}

export async function requireAdmin() {
  const user = await getCurrentUser();

  if (!user || !can(user.role, "VIEW_ALL_REQUESTS")) {
    redirect("/auth/unauthorized");
  }

  return user;
}

export async function requirePermission(permission: Permission) {
  const user = await getCurrentUser();

  if (!user || !can(user.role, permission)) {
    redirect("/auth/unauthorized");
  }

  return user;
}
