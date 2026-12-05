"use client";
import {AdminOnly} from "@/components/AdminOnly";
import {ImportWorkspace} from "@/components/kg/ImportWorkspace";

export default function Page() {
  return <AdminOnly><ImportWorkspace/></AdminOnly>;
}
