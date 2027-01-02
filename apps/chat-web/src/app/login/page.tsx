import { AuthPage } from '@/features/auth/components/AuthPage';

export const metadata = {
  title: 'Sign in to RelayFlow',
  description: 'Sign in to RelayFlow to get back to your chats and groups.',
};

export default function LoginPage() {
  return <AuthPage mode="login" />;
}
