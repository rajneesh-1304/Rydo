"use client";

import React, { useEffect } from "react";
import { Box, CircularProgress } from "@mui/material";
import { useRouter } from "next/navigation";
import { useTaxii } from "@/context/TaxiiContext";

export const AuthGuard: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const router = useRouter();
  const { isLoggedIn, isAuthChecked } = useTaxii();

  useEffect(() => {
    if (isAuthChecked && !isLoggedIn) {
      router.replace("/login");
    }
  }, [isAuthChecked, isLoggedIn, router]);

  if (!isAuthChecked || !isLoggedIn) {
    return (
      <Box
        sx={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#f8fafc",
        }}
      >
        <CircularProgress size={32} />
      </Box>
    );
  }

  return <>{children}</>;
};

