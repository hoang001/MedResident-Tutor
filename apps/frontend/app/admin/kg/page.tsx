"use client";
import {AdminOnly} from "@/components/AdminOnly";
import {GraphWorkspace} from "@/components/kg/GraphWorkspace";

export default function Page() {
  return <AdminOnly><GraphWorkspace/></AdminOnly>;
}
