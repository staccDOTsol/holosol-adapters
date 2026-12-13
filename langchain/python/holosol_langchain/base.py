"""LangChain and LangGraph compatible base tool abstraction (zero required deps)."""

from __future__ import annotations

import asyncio
import json
from abc import ABC, abstractmethod
from typing import Any, Callable, Dict, List, Optional, Sequence, Union


class HolosolToolBase(ABC):
    """Drop-in LangChain/LangGraph compatible tool base class.

    Works standalone with zero third-party dependencies and adapts seamlessly
    to `langchain_core.tools.StructuredTool` via `to_langchain_tool()`.
    """

    name: str
    description: str
    args_schema: Dict[str, Any]
    return_direct: bool = False

    @abstractmethod
    def _run(self, **kwargs: Any) -> str:
        raise NotImplementedError

    async def _arun(self, **kwargs: Any) -> str:
        return await asyncio.to_thread(self._run, **kwargs)

    def _normalize_input(self, tool_input: Union[str, Dict[str, Any]]) -> Dict[str, Any]:
        if isinstance(tool_input, str):
            parsed = json.loads(tool_input)
            if not isinstance(parsed, dict):
                raise ValueError(f'Tool "{self.name}" expected a JSON object input.')
            return parsed
        if isinstance(tool_input, dict):
            if "args" in tool_input and isinstance(tool_input["args"], dict) and (
                tool_input.get("type") == "tool_call" or "id" in tool_input
            ):
                return tool_input["args"]
            return tool_input
        raise TypeError(f'Tool "{self.name}" expected dict or JSON string input.')

    def invoke(
        self,
        tool_input: Union[str, Dict[str, Any]],
        config: Optional[Dict[str, Any]] = None,
    ) -> str:
        _ = config
        kwargs = self._normalize_input(tool_input)
        return self._run(**kwargs)

    async def ainvoke(
        self,
        tool_input: Union[str, Dict[str, Any]],
        config: Optional[Dict[str, Any]] = None,
    ) -> str:
        _ = config
        kwargs = self._normalize_input(tool_input)
        return await self._arun(**kwargs)

    def run(self, tool_input: Union[str, Dict[str, Any]], **kwargs: Any) -> str:
        if isinstance(tool_input, dict):
            merged = {**tool_input, **kwargs}
            return self.invoke(merged)
        return self.invoke(tool_input)

    async def arun(self, tool_input: Union[str, Dict[str, Any]], **kwargs: Any) -> str:
        if isinstance(tool_input, dict):
            merged = {**tool_input, **kwargs}
            return await self.ainvoke(merged)
        return await self.ainvoke(tool_input)

    def batch(
        self,
        inputs: Sequence[Union[str, Dict[str, Any]]],
        config: Optional[Dict[str, Any]] = None,
    ) -> List[str]:
        return [self.invoke(item, config=config) for item in inputs]

    def to_openai_tool(self) -> Dict[str, Any]:
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": self.args_schema,
            },
        }

    def to_langchain_tool(self, structured_tool_cls: Optional[Any] = None) -> Any:
        """Convert into a native `langchain_core.tools.StructuredTool` if installed."""
        cls = structured_tool_cls
        if cls is None:
            from langchain_core.tools import StructuredTool  # type: ignore[import-not-found]

            cls = StructuredTool
        return cls.from_function(
            func=self._run,
            coroutine=self._arun,
            name=self.name,
            description=self.description,
        )


def create_holosol_tool_node(
    tools: Sequence[HolosolToolBase],
) -> Callable[[Dict[str, Any]], Dict[str, List[Dict[str, Any]]]]:
    """LangGraph-compatible ToolNode executing `tool_calls` on the latest message."""
    by_name = {t.name: t for t in tools}

    def _tool_node(state: Dict[str, Any]) -> Dict[str, List[Dict[str, Any]]]:
        messages = state.get("messages") or []
        last = messages[-1] if messages else {}
        tool_calls = (
            last.get("tool_calls", [])
            if isinstance(last, dict)
            else getattr(last, "tool_calls", [])
        )
        out: List[Dict[str, Any]] = []
        for tc in tool_calls:
            tc_name = tc["name"] if isinstance(tc, dict) else tc.name
            tc_args = tc.get("args", {}) if isinstance(tc, dict) else getattr(tc, "args", {})
            tc_id = tc.get("id", tc_name) if isinstance(tc, dict) else getattr(tc, "id", tc_name)
            tool = by_name.get(tc_name)
            if tool is None:
                out.append(
                    {
                        "role": "tool",
                        "tool_call_id": tc_id,
                        "name": tc_name,
                        "content": json.dumps({"ok": False, "error": f"Unknown tool: {tc_name}"}),
                    }
                )
                continue
            try:
                content = tool.invoke(tc_args)
            except Exception as exc:
                content = json.dumps({"ok": False, "error": str(exc)})
            out.append(
                {
                    "role": "tool",
                    "tool_call_id": tc_id,
                    "name": tc_name,
                    "content": content,
                }
            )
        return {"messages": out}

    return _tool_node
