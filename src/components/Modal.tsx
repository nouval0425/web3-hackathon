import {useEffect,useRef,type ReactNode} from "react";
export function Modal({title,close,children}:{title:string;close:()=>void;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current;el?.showModal();return ()=>el?.close();},[]);
  return <dialog ref={ref} aria-label={title} onCancel={e=>{e.preventDefault();close();}}><header><h2>{title}</h2><button onClick={close} aria-label="Close dialog">Close</button></header>{children}</dialog>;
}
