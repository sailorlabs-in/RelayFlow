import { AuthPage } from '@/features/auth/components/AuthPage';

export const metadata = {
  title: 'Create your RelayFlow account',
  description:
    'Create a RelayFlow account to message friends, run groups and make calls.',
};

export default function SignUpPage() {
  return <AuthPage mode="signup" />;
}
