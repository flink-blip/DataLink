package com.datalink.auth;

import com.datalink.common.ApiResponse;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/user")
public class UserController {
    private final UserService userService;

    public UserController(UserService userService) {
        this.userService = userService;
    }

    @GetMapping
    public ApiResponse<List<UserDTO.View>> list() {
        return ApiResponse.ok(userService.list());
    }

    @PostMapping
    public ApiResponse<UserDTO.View> create(@Valid @RequestBody UserDTO.CreateRequest req) {
        return ApiResponse.ok(userService.create(req));
    }

    @PutMapping("/{id}")
    public ApiResponse<UserDTO.View> update(@PathVariable Long id, @RequestBody UserDTO.UpdateRequest req) {
        return ApiResponse.ok(userService.update(id, req));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> delete(@PathVariable Long id) {
        userService.delete(id);
        return ApiResponse.ok();
    }

    /** Admin 重置任意用户密码 */
    @PutMapping("/{id}/password")
    public ApiResponse<Void> resetPassword(@PathVariable Long id, @Valid @RequestBody UserDTO.ChangePasswordRequest req) {
        userService.resetPassword(id, req);
        return ApiResponse.ok();
    }

    /** 当前用户改自己密码（任何角色都能调） */
    @PutMapping("/me/password")
    public ApiResponse<Void> changeOwnPassword(@Valid @RequestBody UserDTO.ChangePasswordRequest req) {
        userService.changeOwnPassword(req);
        return ApiResponse.ok();
    }
}
