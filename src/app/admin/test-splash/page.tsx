"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Layout } from "@/components/layout";
import Image from "next/image";

export default function TestSplashPage() {
  const [showTestSplash, setShowTestSplash] = useState(false);

  const testSplashScreen = () => {
    setShowTestSplash(true);
    setTimeout(() => {
      setShowTestSplash(false);
    }, 2000);
  };

  return (
    <Layout showTellerButton={false}>
      <div className="mx-auto max-w-3xl px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>🖼️ Teste da Splash Screen</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-muted-foreground">
              Clique no botão abaixo para testar a splash screen com as
              configurações atuais:
            </p>
            <ul className="text-sm text-muted-foreground space-y-1">
              <li>• Background: #F2F4F7</li>
              <li>• Logo: logo_positivo.svg</li>
              <li>• Duração: 2 segundos</li>
              <li>• Status bar: #F2F4F7 (em PWA)</li>
            </ul>
            <Button onClick={testSplashScreen} className="w-full">
              Testar Splash Screen
            </Button>
          </CardContent>
        </Card>

        {/* Test Splash Screen */}
        {showTestSplash && (
          <div
            className="fixed inset-0 z-[100] flex flex-col items-center justify-center"
            style={{ backgroundColor: "#F2F4F7" }}
          >
            <div className="flex flex-col items-center">
              <Image
                src="/icons/logo_positivo.svg"
                alt="Teller Logo"
                width={150}
                height={150}
              />
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
}
