// โหลดเฉพาะ API ของ Google ที่เว็บนี้ใช้ ห้าม import จาก 'googleapis' ตรง ๆ ใน src/
// ตัวเต็มพา type ของทุกบริการมาด้วย ทำให้ขั้นตรวจ TypeScript ตอน build ใช้แรมเพิ่มกว่า 1 GB
import { auth, gmail } from 'googleapis/build/src/apis/gmail';
import { drive } from 'googleapis/build/src/apis/drive';
import { sheets } from 'googleapis/build/src/apis/sheets';

export const google = { auth, drive, gmail, sheets };
export type { sheets_v4 } from 'googleapis/build/src/apis/sheets';
