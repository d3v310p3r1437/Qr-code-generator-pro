import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { CenteredPage } from '../components/AppLayout';
import { Logo } from '../components/ui/icons';

export default function NotFoundPage() {
  useEffect(() => {
    document.title = 'Хуудас олдсонгүй | QR Код Үүсгэгч';
  }, []);
  return (
    <CenteredPage>
      <div className="card p-7 flex flex-col gap-3 items-start">
        <Logo size={44} muted />
        <h1 className="text-[22px] font-bold m-0">Хуудас олдсонгүй</h1>
        <p className="text-ink-2 m-0">Таны нээх гэсэн хаяг буруу эсвэл хуудас устгагдсан байна.</p>
        <Link className="btn btn-p" to="/">Нүүр хуудас руу буцах</Link>
      </div>
    </CenteredPage>
  );
}
