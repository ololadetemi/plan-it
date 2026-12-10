import AuthForm from "../AuthForm";
export default function Page() {
  return <AuthForm endpoint="/api/auth/signup" title="Plan-it" sub="Create your account." button="Create account" fields={["email","password"]}
    note="Plan-it stores your email, your tasks and your settings so your planner works on all your devices. Nothing is shared or sold. You can delete your account and everything in it at any time from the settings menu."
    links={[["/login","I already have an account"]]} />;
}
