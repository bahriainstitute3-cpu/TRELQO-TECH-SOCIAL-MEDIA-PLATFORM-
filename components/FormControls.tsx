'use client';

import { forwardRef, useEffect, useRef, useState, type ButtonHTMLAttributes, type ChangeEvent, type FormHTMLAttributes, type InputHTMLAttributes, type MouseEvent, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';

function withControlClass(className?: string) {
  return ['app-form-control', className].filter(Boolean).join(' ');
}

export const AppForm = forwardRef<HTMLFormElement, FormHTMLAttributes<HTMLFormElement>>(function AppForm({ className, ...props }, ref) {
  return <form {...props} ref={ref} className={['app-form', className].filter(Boolean).join(' ')} />;
});

type FileUploadProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>;

export const FormFileUpload = forwardRef<HTMLInputElement, FileUploadProps>(function FormFileUpload({ className, onChange, multiple, ...props }, forwardedRef) {
  const localRef = useRef<HTMLInputElement | null>(null);
  const [selected, setSelected] = useState<File[]>([]);
  const [previews, setPreviews] = useState<{ file: File; url: string | null }[]>([]);

  useEffect(() => {
    const next = selected.map(file => ({
      file,
      url: file.type.startsWith('image/') || file.type.startsWith('video/') ? URL.createObjectURL(file) : null,
    }));
    setPreviews(next);
    return () => next.forEach(item => { if (item.url) URL.revokeObjectURL(item.url); });
  }, [selected]);

  function setRefs(element: HTMLInputElement | null) {
    localRef.current = element;
    if (typeof forwardedRef === 'function') forwardedRef(element);
    else if (forwardedRef) forwardedRef.current = element;
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    setSelected(Array.from(event.currentTarget.files ?? []));
    onChange?.(event);
    if (!input.files?.length) setSelected([]);
  }

  function removeFile(index: number, event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    const remaining = selected.filter((_, fileIndex) => fileIndex !== index);
    const transfer = new DataTransfer();
    remaining.forEach(file => transfer.items.add(file));
    if (localRef.current) {
      localRef.current.files = transfer.files;
      localRef.current.dispatchEvent(new Event('change', { bubbles: true }));
    }
    setSelected(remaining);
  }

  return <span className="form-file-upload">
    <input {...props} ref={setRefs} type="file" multiple={multiple} className={withControlClass(className)} onChange={handleChange} />
    {previews.length > 0 && <span className="form-file-previews" aria-label="Selected files">{previews.map((item, index) => <span className="form-file-preview" key={`${item.file.name}-${item.file.lastModified}-${index}`}>
      {item.url && item.file.type.startsWith('image/') ? <img src={item.url} alt={`Preview of ${item.file.name}`} /> : item.url && item.file.type.startsWith('video/') ? <video preload="none" src={item.url} muted playsInline /> : <span className="form-file-generic" aria-hidden="true">▧</span>}
      <span className="form-file-name" title={item.file.name}>{item.file.name}</span>
      <button type="button" className="form-file-remove" aria-label={`Remove ${item.file.name}`} onClick={event => removeFile(index, event)}>×</button>
    </span>)}</span>}
  </span>;
});

export const FormInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function FormInput(props, ref) {
  if (props.type === 'file') {
    const { type: _type, ...fileProps } = props;
    return <FormFileUpload {...fileProps} ref={ref} />;
  }
  const { className, ...rest } = props;
  return <input {...rest} ref={ref} className={withControlClass(className)} />;
});

export function FormSelect({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={withControlClass(className)} />;
}

export function FormTextarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={withControlClass(className)} />;
}

export const FormButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(function FormButton({ className, ...props }, ref) {
  return <button {...props} ref={ref} className={['app-form-button', className].filter(Boolean).join(' ')} />;
});
