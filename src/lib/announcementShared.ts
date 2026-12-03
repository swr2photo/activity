/** ประกาศในระบบสมัคร — ชนิดข้อมูลและข้อความที่ใช้ร่วมกันทั้งฝั่งผู้ใช้และแอดมิน (ไม่มีโค้ดฝั่งเซิร์ฟเวอร์) */

export type AnnouncementAudience = 'all' | 'years' | 'event' | 'form';

export type Announcement = {
  id: number;
  title: string;
  body: string | null;
  audience: AnnouncementAudience;
  idPrefixes: string[];
  eventKey: string | null;
  formId: string | null;
  formSlug: string | null;
  formTitle: string | null;
  pinned: boolean;
  published: boolean;
  createdAt: string;
  updatedAt: string;
};

export const AUDIENCES: AnnouncementAudience[] = ['all', 'years', 'event', 'form'];

/** ประกาศนี้ส่งถึงใคร (ข้อความสั้นสำหรับแสดงบนการ์ด) */
export function audienceText(a: Pick<Announcement, 'audience' | 'idPrefixes' | 'eventKey' | 'formTitle'>): string {
  switch (a.audience) {
    case 'years':
      return a.idPrefixes.length ? `นักศึกษารหัส ${a.idPrefixes.join(', ')}` : 'ตามชั้นปี';
    case 'event':
      return a.eventKey ? `ผู้เข้าร่วมงาน ${a.eventKey}` : 'ผู้เข้าร่วมงาน';
    case 'form':
      return a.formTitle ? `ผู้สมัคร “${a.formTitle}”` : 'ผู้สมัครฟอร์ม';
    default:
      return 'ทุกคน';
  }
}
