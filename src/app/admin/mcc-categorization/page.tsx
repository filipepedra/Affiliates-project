"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  getAllMCCMappings,
  getUnverifiedMappings,
  getLowConfidenceMappings,
  getMCCMappingsStats,
  MCCMapping,
} from "@/lib/mcc-mapping";
import { EXPENSE_CATEGORIES } from "@/lib/constants/expense-categories";
import { getCategoryBadgeStyle } from "@/lib/categories/category-style";

interface MappingWithCode extends MCCMapping {
  code: string;
}

interface Stats {
  total: number;
  verified: number;
  unverified: number;
  lowConfidence: number;
  highConfidence: number;
  averageConfidence: number;
  byCategory: Record<string, number>;
}

export default function MCCategorizationPage() {
  const [mappings, setMappings] = useState<MappingWithCode[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<Stats | null>(null);
  const [activeTab, setActiveTab] = useState("all");
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage] = useState(50); // Mostrar apenas 50 itens por vez
  const [generatingOptimized, setGeneratingOptimized] = useState(false);
  const [optimizedMessage, setOptimizedMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const loadData = async () => {
    try {
      setLoading(true);
      const [allMappings, statsData] = await Promise.all([
        getAllMCCMappings(),
        getMCCMappingsStats(),
      ]);

      const mappingsArray = Object.entries(allMappings).map(
        ([code, mapping]) => ({
          code,
          ...mapping,
        })
      );

      setMappings(mappingsArray);
      setStats(statsData);
    } catch (error) {
      console.error("Error loading data:", error);
    } finally {
      setLoading(false);
    }
  };

  const loadMappingsByTab = useCallback(async () => {
    try {
      let targetMappings: Record<string, MCCMapping> = {};

      switch (activeTab) {
        case "unverified":
          targetMappings = await getUnverifiedMappings();
          break;
        case "low-confidence":
          targetMappings = await getLowConfidenceMappings();
          break;
        default:
          targetMappings = await getAllMCCMappings();
      }

      const mappingsArray = Object.entries(targetMappings).map(
        ([code, mapping]) => ({
          code,
          ...mapping,
        })
      );

      setMappings(mappingsArray);
    } catch (error) {
      console.error("Error loading mappings by tab:", error);
    }
  }, [activeTab]);

  // Carregar dados iniciais
  useEffect(() => {
    loadData();
  }, []);

  // Filtrar mappings baseado na aba ativa
  useEffect(() => {
    loadMappingsByTab();
    setCurrentPage(1); // Reset página ao mudar aba
  }, [activeTab, loadMappingsByTab]);

  // Reset página quando filtros mudarem
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, selectedCategory]);

  // Filtros memoizados para performance
  const filteredMappings = useMemo(() => {
    let filtered = mappings;

    // Filtro de busca
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      filtered = filtered.filter(
        mapping =>
          mapping.code.includes(term) ||
          mapping.description.toLowerCase().includes(term) ||
          mapping.category.toLowerCase().includes(term) ||
          mapping.reasoning.toLowerCase().includes(term)
      );
    }

    // Filtro de categoria
    if (selectedCategory !== "all") {
      filtered = filtered.filter(
        mapping => mapping.category === selectedCategory
      );
    }

    return filtered;
  }, [mappings, searchTerm, selectedCategory]);

  // Paginação memoizada
  const paginatedMappings = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    const endIndex = startIndex + itemsPerPage;
    return filteredMappings.slice(startIndex, endIndex);
  }, [filteredMappings, currentPage, itemsPerPage]);

  const totalPages = Math.ceil(filteredMappings.length / itemsPerPage);

  const updateMapping = useCallback(
    (code: string, updates: Partial<MCCMapping>) => {
      setMappings(prev =>
        prev.map(mapping =>
          mapping.code === code ? { ...mapping, ...updates } : mapping
        )
      );
      setHasUnsavedChanges(true);
      setSaveMessage(null); // Limpar mensagens anteriores
    },
    []
  );

  const markAsVerified = useCallback(
    (code: string) => {
      updateMapping(code, { verified: true });
    },
    [updateMapping]
  );

  const saveChanges = async () => {
    setSaving(true);
    setSaveMessage(null);

    try {
      // Converter array de volta para objeto
      const mappingsObject = mappings.reduce(
        (acc, mapping) => {
          const { code, ...rest } = mapping;
          acc[code] = rest;
          return acc;
        },
        {} as Record<string, MCCMapping>
      );

      const response = await fetch("/api/mcc-mappings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mappings: mappingsObject }),
      });

      const data = await response.json();

      if (data.success) {
        setHasUnsavedChanges(false);
        setSaveMessage({
          type: "success",
          text: `✅ ${data.count} mapeamentos salvos com sucesso!`,
        });

        // Recarregar estatísticas
        const newStats = await getMCCMappingsStats();
        setStats(newStats);
      } else {
        setSaveMessage({
          type: "error",
          text: `❌ Erro ao salvar: ${data.error}`,
        });
      }
    } catch (error) {
      setSaveMessage({
        type: "error",
        text: `❌ Erro de conexão: ${error instanceof Error ? error.message : "Erro desconhecido"}`,
      });
    } finally {
      setSaving(false);
    }
  };

  const discardChanges = () => {
    if (
      confirm("Tem certeza que deseja descartar todas as mudanças não salvas?")
    ) {
      window.location.reload();
    }
  };

  const generateOptimizedFile = async () => {
    setGeneratingOptimized(true);
    setOptimizedMessage(null);

    try {
      const response = await fetch("/api/mcc-categories-optimized", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });

      const data = await response.json();

      if (data.success) {
        setOptimizedMessage({
          type: "success",
          text: `✅ Arquivo otimizado criado: ${data.count} códigos MCC → ${data.filePath}`,
        });
      } else {
        setOptimizedMessage({
          type: "error",
          text: `❌ Erro ao gerar arquivo: ${data.error}`,
        });
      }
    } catch (error) {
      setOptimizedMessage({
        type: "error",
        text: `❌ Erro de conexão: ${error instanceof Error ? error.message : "Erro desconhecido"}`,
      });
    } finally {
      setGeneratingOptimized(false);
    }
  };

  const getConfidenceBadge = (confidence: number) => {
    if (confidence >= 0.9) return <Badge variant="default">Alta</Badge>;
    if (confidence >= 0.7) return <Badge variant="secondary">Média</Badge>;
    return <Badge variant="destructive">Baixa</Badge>;
  };

  if (loading) {
    return (
      <div className="container mx-auto p-8">
        <div className="flex items-center justify-center h-64">
          <div className="text-center">
            <div className="animate-spin rounded-full h-32 w-32 border-b-2 border-gray-900 mx-auto"></div>
            <p className="mt-4 text-gray-600">Carregando mapeamentos MCC...</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="text-center">
          <h1 className="text-4xl font-bold mb-2">
            🏷️ Categorização de Códigos MCC
          </h1>
          <p className="text-gray-600">
            Revise e ajuste as categorizações automáticas dos códigos MCC
          </p>
        </div>

        {/* Botão de Salvar - Aparece quando há mudanças não salvas */}
        {hasUnsavedChanges && (
          <Card className="border-yellow-200 bg-yellow-50">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-yellow-700 font-medium">
                    ⚠️ Você tem mudanças não salvas
                  </span>
                  <Badge
                    variant="outline"
                    className="text-yellow-700 border-yellow-300"
                  >
                    {mappings.filter(m => m.code).length} códigos
                  </Badge>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    onClick={discardChanges}
                    disabled={saving}
                    size="sm"
                  >
                    🗑️ Descartar
                  </Button>
                  <Button
                    onClick={saveChanges}
                    disabled={saving}
                    size="sm"
                    className="bg-green-600 hover:bg-green-700"
                  >
                    {saving ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                        Salvando...
                      </>
                    ) : (
                      <>💾 Salvar Mudanças</>
                    )}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Mensagens de Feedback */}
        {saveMessage && (
          <Card
            className={
              saveMessage.type === "success"
                ? "border-green-200 bg-green-50"
                : "border-red-200 bg-red-50"
            }
          >
            <CardContent className="p-4">
              <div
                className={
                  saveMessage.type === "success"
                    ? "text-green-700"
                    : "text-red-700"
                }
              >
                {saveMessage.text}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Mensagens do Arquivo Otimizado */}
        {optimizedMessage && (
          <Card
            className={
              optimizedMessage.type === "success"
                ? "border-blue-200 bg-blue-50"
                : "border-red-200 bg-red-50"
            }
          >
            <CardContent className="p-4">
              <div
                className={
                  optimizedMessage.type === "success"
                    ? "text-blue-700"
                    : "text-red-700"
                }
              >
                {optimizedMessage.text}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Estatísticas */}
        {stats && (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <Card>
              <CardContent className="p-4">
                <div className="text-2xl font-bold">{stats.total}</div>
                <div className="text-sm text-gray-600">Total de códigos</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="text-2xl font-bold text-green-600">
                  {stats.verified}
                </div>
                <div className="text-sm text-gray-600">Verificados</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="text-2xl font-bold text-yellow-600">
                  {stats.unverified}
                </div>
                <div className="text-sm text-gray-600">Não verificados</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="text-2xl font-bold text-blue-600">
                  {(stats.averageConfidence * 100).toFixed(1)}%
                </div>
                <div className="text-sm text-gray-600">Confiança média</div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Botão para gerar arquivo otimizado */}
        <Card className="border-purple-200 bg-purple-50">
          <CardContent className="p-6">
            <div className="flex flex-col md:flex-row items-center justify-between gap-4">
              <div className="flex-1">
                <h3 className="font-semibold text-lg text-purple-800 mb-2">
                  🚀 Arquivo Otimizado para Produção
                </h3>
                <p className="text-purple-700 text-sm">
                  Gere um arquivo otimizado contendo apenas os códigos MCC e
                  suas categorias (sem description, confidence, reasoning,
                  verified) para uso na categorização automática das transações
                  da tabela UnifiedTransactions.
                </p>
                <p className="text-purple-600 text-xs mt-2">
                  📁 Arquivo gerado:{" "}
                  <code>src/data/mcc-mappings-category-only.json</code>
                </p>
              </div>
              <Button
                onClick={generateOptimizedFile}
                disabled={generatingOptimized}
                className="bg-purple-600 hover:bg-purple-700 text-white min-w-48"
              >
                {generatingOptimized ? (
                  <>
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                    Gerando...
                  </>
                ) : (
                  <>⚡ Gerar Arquivo Otimizado</>
                )}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Tabs */}
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="all">Todos ({stats?.total || 0})</TabsTrigger>
            <TabsTrigger value="unverified">
              Não verificados ({stats?.unverified || 0})
            </TabsTrigger>
            <TabsTrigger value="low-confidence">
              Baixa confiança ({stats?.lowConfidence || 0})
            </TabsTrigger>
          </TabsList>

          <TabsContent value={activeTab} className="space-y-4">
            {/* Filtros */}
            <Card>
              <CardContent className="p-6">
                <div className="flex flex-col md:flex-row gap-4">
                  <div className="flex-1">
                    <Input
                      type="text"
                      placeholder="Buscar por código, descrição, categoria ou motivo..."
                      value={searchTerm}
                      onChange={e => setSearchTerm(e.target.value)}
                    />
                  </div>
                  <div className="w-full md:w-64">
                    <Select
                      value={selectedCategory}
                      onValueChange={setSelectedCategory}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Filtrar por categoria" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todas as categorias</SelectItem>
                        {EXPENSE_CATEGORIES.map(category => (
                          <SelectItem key={category} value={category}>
                            {category}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="mt-4 text-sm text-gray-600">
                  Mostrando {paginatedMappings.length} de{" "}
                  {filteredMappings.length} códigos
                  {filteredMappings.length !== mappings.length &&
                    ` (${mappings.length} total)`}
                </div>
              </CardContent>
            </Card>

            {/* Controles de Paginação */}
            {totalPages > 1 && (
              <Card>
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <div className="text-sm text-gray-600">
                      Página {currentPage} de {totalPages}
                    </div>
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setCurrentPage(Math.max(1, currentPage - 1))
                        }
                        disabled={currentPage === 1}
                      >
                        ← Anterior
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setCurrentPage(Math.min(totalPages, currentPage + 1))
                        }
                        disabled={currentPage === totalPages}
                      >
                        Próxima →
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Lista de Mapeamentos */}
            <div className="grid gap-4">
              {paginatedMappings.map(mapping => {
                const categoryBadgeStyle = getCategoryBadgeStyle(
                  mapping.category,
                  "expenses"
                );

                return (
                  <Card
                    key={mapping.code}
                    className={
                      mapping.verified
                        ? "border-green-200 bg-green-50/30"
                        : "border-yellow-200 bg-yellow-50/30"
                    }
                  >
                    <CardContent className="p-6">
                      <div className="flex flex-col lg:flex-row gap-4">
                        {/* Informações do código */}
                        <div className="flex-1 space-y-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-bold text-lg">
                              MCC {mapping.code}
                            </h3>
                            {getConfidenceBadge(mapping.confidence)}
                            <Badge
                              variant={
                                mapping.verified ? "default" : "secondary"
                              }
                              className={mapping.verified ? "bg-green-600" : ""}
                            >
                              {mapping.verified
                                ? "✓ Verificado"
                                : "⏳ Não verificado"}
                            </Badge>
                          </div>

                          <p className="text-gray-700 font-medium">
                            {mapping.description}
                          </p>

                          <div className="flex items-center gap-2">
                            <span className="text-sm text-gray-500">
                              Categoria atual:
                            </span>
                            <Badge
                              className={categoryBadgeStyle.className}
                              style={categoryBadgeStyle.style}
                            >
                              {mapping.category}
                            </Badge>
                          </div>

                          <p className="text-sm text-gray-600">
                            <strong>Confiança:</strong>{" "}
                            {(mapping.confidence * 100).toFixed(1)}%
                          </p>

                          <p className="text-sm text-gray-600">
                            <strong>Motivo:</strong> {mapping.reasoning}
                          </p>
                        </div>

                        {/* Controles */}
                        <div className="flex flex-col gap-2 min-w-64">
                          <Select
                            value={mapping.category}
                            onValueChange={newCategory =>
                              updateMapping(mapping.code, {
                                category: newCategory,
                              })
                            }
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {EXPENSE_CATEGORIES.map(category => (
                                <SelectItem key={category} value={category}>
                                  {category}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>

                          <Button
                            onClick={() => markAsVerified(mapping.code)}
                            disabled={mapping.verified}
                            className="w-full"
                            variant={mapping.verified ? "outline" : "default"}
                          >
                            {mapping.verified
                              ? "✓ Verificado"
                              : "✓ Marcar como Verificado"}
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>

            {filteredMappings.length === 0 && (
              <Card>
                <CardContent className="p-8 text-center">
                  <p className="text-gray-500">
                    Nenhum código MCC encontrado com os filtros aplicados.
                  </p>
                </CardContent>
              </Card>
            )}

            {/* Paginação inferior */}
            {totalPages > 1 && (
              <Card>
                <CardContent className="p-4">
                  <div className="flex items-center justify-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setCurrentPage(1)}
                      disabled={currentPage === 1}
                    >
                      ← Primeira
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setCurrentPage(Math.max(1, currentPage - 1))
                      }
                      disabled={currentPage === 1}
                    >
                      Anterior
                    </Button>

                    <span className="px-4 py-2 text-sm">
                      {currentPage} de {totalPages}
                    </span>

                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setCurrentPage(Math.min(totalPages, currentPage + 1))
                      }
                      disabled={currentPage === totalPages}
                    >
                      Próxima
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setCurrentPage(totalPages)}
                      disabled={currentPage === totalPages}
                    >
                      Última →
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
