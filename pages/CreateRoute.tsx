import React, { useEffect } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { useRequiredMe } from '../lib/profile';
import { isUuid } from '../components/qrMeta';
import CreateQRPage from '../components/create/CreateQRPage';

import { t } from '../shared/i18n';
/** /create → create mode; /qr/:id/edit → edit mode. The page navigates itself after saving. */
export function CreateRoute() {
  const me = useRequiredMe();
  useEffect(() => {
    document.title = t('Шинэ QR үүсгэх | QR Код Үүсгэгч');
  }, []);
  return <CreateQRPage me={me} mode="create" />;
}

export function EditRoute() {
  const me = useRequiredMe();
  const { id } = useParams<{ id: string }>();
  useEffect(() => {
    document.title = t('QR засах | QR Код Үүсгэгч');
  }, []);
  if (!isUuid(id)) return <Navigate to="/dashboard" replace />;
  return <CreateQRPage key={id} me={me} mode="edit" qrId={id} />;
}
