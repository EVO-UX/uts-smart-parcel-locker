import { notFound } from 'next/navigation';
import { AdminDashboard } from '@/components/AdminDashboard';
export default async function AdminTab({ params }: { params: Promise<{ tab: string }> }) {
  const { tab } = await params;
  if (!['lockers', 'students', 'history', 'settings'].includes(tab)) notFound();
  return <AdminDashboard tab={tab} />;
}
