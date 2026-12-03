import type { Metadata } from 'next';
import SignupIndexClient from './SignupIndexClient';

export const metadata: Metadata = {
  title: 'สมัครเข้าร่วมงาน | คณะวิทยาศาสตร์ ม.อ.',
  description: 'งานที่เปิดรับสมัคร เช่น งานรับน้อง — เลือกงานที่ตรงกับคุณแล้วสมัครออนไลน์',
};

export default function SignupIndexPage() {
  return <SignupIndexClient />;
}
