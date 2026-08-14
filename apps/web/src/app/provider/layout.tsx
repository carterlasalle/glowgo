import AuthGuard from "@/components/auth-guard";

export default function ProviderLayout({ children }: { children: React.ReactNode }) {
  return <AuthGuard role="provider">{children}</AuthGuard>;
}
