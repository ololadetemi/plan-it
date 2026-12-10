import AuthForm from "../AuthForm";
export default async function Page({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const { deleted } = await searchParams;
  return <AuthForm endpoint="/api/auth/login" title="Plan-it" sub="Sign in to your planner." button="Sign in" fields={["email","password"]}
    notice={deleted ? "Your account and all your tasks have been deleted." : undefined}
    links={[["/signup","Create an account"],["/forgot","Forgot password?"]]} />;
}
