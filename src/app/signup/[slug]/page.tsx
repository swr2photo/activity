import type { Metadata } from 'next';
import SignupClient from './SignupClient';
import { getFormBySlug } from '@/lib/signup';
import { isDbConfigured } from '@/lib/db';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  try {
    if (!isDbConfigured()) return { title: 'สมัครเข้าร่วมงาน | คณะวิทยาศาสตร์ ม.อ.' };
    const form = await getFormBySlug(slug);
    return {
      title: form ? `${form.title} | คณะวิทยาศาสตร์ ม.อ.` : 'ไม่พบฟอร์มสมัคร',
      description: form?.description?.slice(0, 160) || 'สมัครเข้าร่วมงานออนไลน์',
    };
  } catch {
    return { title: 'สมัครเข้าร่วมงาน | คณะวิทยาศาสตร์ ม.อ.' };
  }
}

export default async function SignupPage({ params }: Props) {
  const { slug } = await params;
  return <SignupClient slug={slug} />;
}
