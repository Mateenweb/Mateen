import { redirect } from 'next/navigation';
// مجرد تحويل مؤقت: الصفحة الرئيسية الفعلية لسه في html/home.html. (ما بتتنشر: CI بينسخ html/ و _next/ بس)
export default function Index() { redirect('/html/home.html'); }
