"use client"

import { useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { DashboardShell } from "@/components/dashboard-shell"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { CheckCircle2, XCircle, Loader2 } from "lucide-react"
import { completeBankConnection } from "@/app/actions/bank-connection"

export default function BankConnectionCallback() {
  const [status, setStatus] = useState<"loading" | "success" | "error">("loading")
  const [message, setMessage] = useState("Processando sua conexão bancária...")
  const router = useRouter()
  const searchParams = useSearchParams()

  useEffect(() => {
    async function processCallback() {
      try {
        // Get parameters from URL
        const bankId = searchParams.get("bank_id")
        const consentId = searchParams.get("consent_id")
        const callbackStatus = searchParams.get("status")

        if (!bankId || !consentId) {
          setStatus("error")
          setMessage("Parâmetros inválidos. Não foi possível completar a conexão.")
          return
        }

        if (callbackStatus !== "approved") {
          setStatus("error")
          setMessage("A autorização foi negada ou cancelada pelo banco.")
          return
        }

        // Process the connection
        const formData = new FormData()
        formData.append("bankId", bankId)
        formData.append("consentId", consentId)

        const response = await completeBankConnection(formData)

        if (response.success) {
          setStatus("success")
          setMessage("Banco conectado com sucesso! Redirecionando para o dashboard...")

          // Redirect after a short delay
          setTimeout(() => {
            router.push("/")
          }, 2000)
        } else {
          setStatus("error")
          setMessage(response.message || "Erro ao finalizar a conexão com o banco.")
        }
      } catch (error) {
        console.error("Error processing callback:", error)
        setStatus("error")
        setMessage("Ocorreu um erro ao processar a conexão. Tente novamente.")
      }
    }

    processCallback()
  }, [searchParams, router])

  return (
    <DashboardShell>
      <div className="mx-auto max-w-md">
        <Card>
          <CardHeader>
            <CardTitle>Conexão Bancária</CardTitle>
            <CardDescription>Processando sua solicitação de conexão</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-center justify-center py-6">
            {status === "loading" && (
              <div className="flex flex-col items-center text-center">
                <Loader2 className="h-16 w-16 animate-spin text-primary mb-4" />
                <p>{message}</p>
              </div>
            )}

            {status === "success" && (
              <div className="flex flex-col items-center text-center">
                <CheckCircle2 className="h-16 w-16 text-green-500 mb-4" />
                <p>{message}</p>
              </div>
            )}

            {status === "error" && (
              <div className="flex flex-col items-center text-center">
                <XCircle className="h-16 w-16 text-destructive mb-4" />
                <Alert variant="destructive" className="mt-2">
                  <AlertTitle>Erro</AlertTitle>
                  <AlertDescription>{message}</AlertDescription>
                </Alert>
              </div>
            )}
          </CardContent>
          <CardFooter className="flex justify-center">
            {status !== "loading" && <Button onClick={() => router.push("/")}>Voltar para o Dashboard</Button>}
          </CardFooter>
        </Card>
      </div>
    </DashboardShell>
  )
}

