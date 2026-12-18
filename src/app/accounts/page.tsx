import { ReactNode } from "react";
import AccountsLayout from "./clientComps";

export default function Page({children}: {children: ReactNode}){
    return <AccountsLayout>{children}</AccountsLayout>
}